/**
 * Read-only coverage report: what the database actually holds, per
 * competition and table (Data and Model Ownership Readiness Plan, A2;
 * docs/strategy/data-model-ownership/gap-analysis.md §2.2).
 *
 *   npm run coverage:report -w @mantua/server -- [out=<dir>]
 *
 * Refuses to start unless the session is read-only: the workflow
 * (`coverage-report.yml`) sets default_transaction_read_only on the
 * connection. Locally, put `?options=-c%20default_transaction_read_only%3Don`
 * on DATABASE_URL. Writes coverage-report.md and coverage-report.json to
 * `out` (default ./coverage-report). Prints the database host and name
 * only, never the URL.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pg from "pg";

import { coverageQueries } from "../lib/data-sources/coverage-queries.ts";
import { eventCoverage } from "../lib/data-sources/event-coverage.ts";

type Row = Record<string, unknown>;

function cell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string") return v.replaceAll("|", "\\|").replace(/[\r\n]+/g, " ");
  if (typeof v === "number" || typeof v === "bigint" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

function markdownTable(rows: readonly Row[]): string {
  if (rows.length === 0) return "_No rows._";
  const cols = Object.keys(rows[0] ?? {});
  const head = `| ${cols.join(" | ")} |\n| ${cols.map(() => "---").join(" | ")} |`;
  return [head, ...rows.map((r) => `| ${cols.map((c) => cell(r[c])).join(" | ")} |`)].join("\n");
}

async function main(): Promise<void> {
  const url = process.env["DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is not set");
  const outArg = process.argv.slice(2).find((a) => a.startsWith("out="));
  const out = resolve(outArg ? outArg.slice(4) : "coverage-report");
  const u = new URL(url);
  const where = `${u.hostname}/${u.pathname.slice(1)}`;
  console.log(`Database: ${where}`);

  const client = new pg.Client({ connectionString: url, statement_timeout: 120_000 });
  await client.connect();
  try {
    const ro = await client.query<{ transaction_read_only: string }>("show transaction_read_only");
    if (ro.rows[0]?.transaction_read_only !== "on")
      throw new Error(
        "refusing: the session is not read-only (set default_transaction_read_only=on)",
      );
    const present = new Set(
      (
        await client.query<{ name: string }>(
          `select table_name as name from information_schema.tables where table_schema = 'public'`,
        )
      ).rows.map((r) => r.name),
    );

    const hasLineAt =
      (
        await client.query(
          "select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'line_at'",
        )
      ).rows.length > 0;
    const at = new Date().toISOString();
    const sections: { id: string; about: string; rows: Row[] | null; error?: string }[] = [];
    const queries = [...coverageQueries(hasLineAt), ...eventCoverage(present)];
    for (const q of queries) {
      if (q.requires?.some((name) => !present.has(name))) {
        sections.push({ id: q.id, about: q.about, rows: null, error: "dependency absent" });
        continue;
      }
      if (!present.has(q.table)) {
        sections.push({ id: q.id, about: q.about, rows: null, error: "table absent" });
        continue;
      }
      try {
        const r = await client.query<Row>(q.sql);
        sections.push({ id: q.id, about: q.about, rows: r.rows });
        console.log(`${q.id}: ${String(r.rows.length)} groups`);
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        sections.push({ id: q.id, about: q.about, rows: null, error });
        console.log(`${q.id}: error ${error}`);
      }
    }

    mkdirSync(out, { recursive: true });
    writeFileSync(
      join(out, "coverage-report.json"),
      JSON.stringify({ at, database: where, sections }, null, 2),
    );
    const md = [
      `# Coverage report`,
      ``,
      `Read ${at} from ${where}, read-only. Counts are what is stored, not what the sources publish.`,
      ...sections.flatMap((s) => [
        ``,
        `## ${s.id}`,
        ``,
        s.about,
        ``,
        s.rows ? markdownTable(s.rows) : `_Skipped: ${s.error ?? "unknown"}._`,
      ]),
      ``,
    ].join("\n");
    writeFileSync(join(out, "coverage-report.md"), md);
    console.log(`Wrote ${join(out, "coverage-report.md")}`);
    if (
      sections.some((s) => s.error && s.error !== "table absent" && s.error !== "dependency absent")
    )
      process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});

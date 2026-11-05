/**
 * Task 101 — render the internal venue benchmark as Markdown.
 *
 *   npm run benchmark:venue -w @mantua/server -- [source=<url|file>] [out=<path>]
 *
 * `source` is the operator endpoint (`/api/ops/venue-benchmark`, sent with
 * `Authorization: Bearer $MANTUA_OPS_KEY` from the shell, never printed) or
 * a saved JSON file. Without `out` the Markdown goes to stdout: the report
 * is for the operator, not for the repository's public documents.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { renderVenueBenchmark } from "../lib/venues/venue-benchmark-render.ts";
import type { VenueBenchmark } from "../lib/venues/venue-benchmark.ts";

const arg = (k: string, d: string): string =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;

async function load(source: string): Promise<VenueBenchmark> {
  if (!/^https?:\/\//.test(source)) {
    return JSON.parse(readFileSync(source, "utf8")) as VenueBenchmark;
  }
  const key = process.env["MANTUA_OPS_KEY"];
  if (!key) throw new Error("MANTUA_OPS_KEY is not set in this shell");
  const res = await fetch(source, { headers: { authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`${source} answered ${String(res.status)}`);
  return (await res.json()) as VenueBenchmark;
}

async function main(): Promise<void> {
  const md = renderVenueBenchmark(
    await load(arg("source", "http://localhost:3001/api/ops/venue-benchmark")),
  );
  const out = arg("out", "");
  if (out === "") {
    process.stdout.write(md);
    return;
  }
  writeFileSync(out, md);
  console.log(`venue benchmark: ${out}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

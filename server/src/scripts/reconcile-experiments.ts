import { readFileSync } from "node:fs";
import { registrySchema, holdoutsSchema } from "../lib/experiments/registry.ts";
import { reconcile } from "../lib/experiments/reconcile.ts";

function read(name: string): unknown {
  return JSON.parse(
    readFileSync(new URL("../../../docs/experiments/" + name + ".json", import.meta.url), "utf8"),
  );
}
const report = reconcile(
  registrySchema.parse(read("registry")).experiments,
  holdoutsSchema.parse(read("holdouts")).holdouts,
);
console.log(JSON.stringify(report, null, 2));
if (report.problems.length) process.exitCode = 1;

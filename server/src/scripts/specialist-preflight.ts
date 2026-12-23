import { readFileSync } from "node:fs";
import { holdoutsSchema } from "../lib/experiments/registry.ts";
import { specialistPreflight } from "../lib/benchmark/specialist-panel.ts";
const cohort = process.argv.at(2);
if (!cohort?.trim()) throw new Error("Expected cohort identifier");
const { holdouts } = holdoutsSchema.parse(
  JSON.parse(
    readFileSync(new URL("../../../docs/experiments/holdouts.json", import.meta.url), "utf8"),
  ),
);
const result = specialistPreflight(cohort, holdouts);
console.log(JSON.stringify(result, null, 2));
if (!result.allowed) process.exitCode = 2;

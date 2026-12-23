import { readFileSync } from "node:fs";
import {
  providerShadow,
  syntheticShadow,
  syntheticWindow,
} from "../lib/data-sources/provider-shadow.ts";

const args = process.argv.slice(2);
const [league, incumbent, candidate, file] = args;
if (league === "--example" && args.length === 1) {
  console.log(JSON.stringify(syntheticWindow(), null, 2));
} else if (league === "--synthetic" && args.length === 1) {
  console.log(JSON.stringify({ synthetic: true, comparison: syntheticShadow() }, null, 2));
} else if (league && incumbent && candidate && file && args.length === 4) {
  const report = providerShadow(league, incumbent, candidate, (): unknown =>
    JSON.parse(readFileSync(file, "utf8")),
  );
  console.log(JSON.stringify(report, null, 2));
  if (report.blocked) process.exitCode = 2;
} else throw new Error("Expected --example, --synthetic or LEAGUE INCUMBENT CANDIDATE FILE");

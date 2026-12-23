import { preflight } from "../lib/experiments/prospective-plan.ts";
const report = preflight();
console.log(JSON.stringify(report, null, 2));
if (!report.collectionAllowed) process.exitCode = 2;

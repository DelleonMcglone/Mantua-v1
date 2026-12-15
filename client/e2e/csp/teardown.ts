import { existsSync, readFileSync } from "node:fs";
import { CANARY_HOST } from "./canary-host.ts";

/**
 * SEC-014 — fails the CSP suite when the browser reported any violation of
 * the enforced policy during the run, even one no spec noticed (a blocked
 * font, a refused connection the app tolerated). The fix is an entry in
 * server/src/lib/security/csp.ts, never a looser policy here.
 */
export default function teardown(): void {
  const file = process.env.CSP_VIOLATIONS_FILE;
  if (!file || !existsSync(file)) throw new Error("CSP_VIOLATIONS_FILE is missing");
  const all = readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "");
  // The canary spec's one deliberate violation proves reports arrive.
  if (!all.some((l) => l.includes(CANARY_HOST))) {
    throw new Error("No CSP report reached the collector: the suite cannot see violations.");
  }
  const lines = all.filter((l) => !l.includes(CANARY_HOST));
  if (lines.length === 0) return;
  const shown = [...new Set(lines)].slice(0, 20).join("\n");
  throw new Error(`The enforced CSP was violated ${String(lines.length)} time(s):\n${shown}`);
}

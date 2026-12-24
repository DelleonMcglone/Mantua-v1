/**
 * Read-only: which past paper buys did not fit the exposure limits once the
 * orders then outstanding are counted (`lib/paper-trading/exposure-audit.ts`).
 *
 *   npx tsx src/scripts/paper-exposure-audit.ts out=../paper-exposure-audit
 *
 * Refuses to start unless the database session is read-only (the workflow
 * sets default_transaction_read_only).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { auditExposure, renderExposureAudit } from "../lib/paper-trading/exposure-audit.ts";
import { arg } from "./odds-shared.ts";

async function main(): Promise<void> {
  const mode = await db.execute(sql`show default_transaction_read_only`);
  if (mode.rows[0]?.["default_transaction_read_only"] !== "on")
    throw new Error("refusing to run: the database session is not read-only");
  const out = arg("out", "../paper-exposure-audit");
  const a = await auditExposure(db);
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "paper-exposure-audit.md"),
    renderExposureAudit(a, new Date().toISOString()),
  );
  writeFileSync(join(out, "paper-exposure-audit.json"), `${JSON.stringify(a, null, 2)}\n`);
  console.log(
    `${String(a.buysChecked)} accepted buys: ${String(a.over.length)} did not fit, ${String(a.unknown.length)} could not be checked, ${String(a.mismatched.length)} fill mismatches`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });

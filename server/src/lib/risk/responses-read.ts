/**
 * Task 026 — the risk policy's responses in force for an account type,
 * from stored data, for the production sizing and call paths. Production
 * sizes and calls are for the paper portfolio. A database without the
 * portfolio tables has no account and so no response.
 */

import type { DB } from "../../db/client.ts";
import { errorText } from "../error-text.ts";
import type { AccountType } from "../ledger/types.ts";
import type { ActiveResponse } from "./status.ts";
import { riskStatusAt } from "./status-read.ts";

/**
 * @param db the Drizzle client
 * @param type paper or live
 * @param asOf unix ms
 */
export async function riskResponsesAt(
  db: DB,
  type: AccountType,
  asOf: number,
): Promise<ActiveResponse[]> {
  try {
    return (await riskStatusAt(db, type, asOf)).responses;
  } catch (e) {
    if (/does not exist/.test(errorText(e))) return [];
    throw e;
  }
}

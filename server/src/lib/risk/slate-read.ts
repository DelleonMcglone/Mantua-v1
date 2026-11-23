/**
 * Task 026 — the week's slate sized as production sizes it: Task 018's
 * slate sizing with Task 024's pre-trade exposure check and the risk
 * policy's responses for the paper portfolio. Read-only.
 */

import type { DB } from "../../db/client.ts";
import { exposureToolsAt, slateGameIds } from "../exposure/fit-read.ts";
import type { PortfolioState } from "../sizing/portfolio.ts";
import type { SettingsVersion } from "../sizing/settings.ts";
import { sizeSlateAt } from "../sizing/size-read.ts";
import { riskResponsesAt } from "./responses-read.ts";

/**
 * @param db the Drizzle client
 * @param asOf unix ms
 * @param pf the portfolio sized against
 * @param versions the sizing settings versions (the committed ones when omitted)
 */
export async function gatedSlateAt(
  db: DB,
  asOf: number,
  pf: PortfolioState,
  versions?: readonly SettingsVersion[],
) {
  const tools = await exposureToolsAt(db, await slateGameIds(db, asOf), asOf);
  const responses = await riskResponsesAt(db, "paper", asOf);
  return { responses, slate: await sizeSlateAt(db, asOf, pf, versions, tools?.fitFor, responses) };
}

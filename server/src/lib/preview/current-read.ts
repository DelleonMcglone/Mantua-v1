/**
 * Task 028 — the sources as they are now, for a preview's validity: the
 * worst fill price for the previewed size and its staleness (Task 012),
 * the market status, the spec version in force (Task 013), and Mantua's
 * call (Task 020, read the same way the preview read it). Read-only.
 */

import type { DB } from "../../db/client.ts";
import { getSpec } from "../contract-spec/store.ts";
import { portfolioStateAt } from "../ledger/state-read.ts";
import { riskStatusAt } from "../risk/status-read.ts";
import { paperPortfolio } from "../sizing/portfolio.ts";
import { assessDetailed } from "../trade-quality/assess-read.ts";
import { getExecutablePrice } from "../venue-data/read-executable.ts";
import { latestStatuses } from "../venue-data/read-rows.ts";
import { invalidationsOf } from "../events/preview-read.ts";
import type { Current } from "./freeze.ts";

/**
 * @param db the Drizzle client
 * @param contractId the previewed contract
 * @param size the previewed size
 * @param now unix ms
 * @param previewId the preview, whose event invalidations (Task 031) are read
 */
export async function currentOf(
  db: DB,
  contractId: string,
  size: number,
  now: number,
  previewId: string | null = null,
): Promise<Current> {
  const exec = size > 0 ? await getExecutablePrice(db, contractId, "buy", size, now) : null;
  const pf = await portfolioStateAt(db, "paper", now);
  const risk = await riskStatusAt(db, "paper", now, now).catch(() => null);
  const d = await assessDetailed(db, contractId, "yes", now, {
    portfolio: pf.ok ? pf.state : paperPortfolio(0),
    ...(risk ? { responses: risk.responses } : {}),
  }).catch(() => null);
  return {
    at: now,
    worstPrice: exec?.result?.worstPrice ?? null,
    stale: exec?.stale ?? true,
    staleReasons: exec?.staleReasons ?? ["no executable price"],
    specVersion: (await getSpec(db, contractId, now))?.version ?? null,
    call: d?.assessment.call ?? null,
    status: (await latestStatuses(db, [contractId], new Date(now))).at(0)?.status ?? null,
    events: previewId ? await invalidationsOf(db, previewId, now) : [],
  };
}

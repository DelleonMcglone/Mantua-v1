/**
 * Task 010 — the production model's weekly checks: the automatic-demotion
 * rule over its last 200 scored games at each decision time (a critical
 * alert when it fires; the caller appends the demotion), and a warning for
 * every recorded version of a shadow or production model that is not
 * registered (a code or parameter change, which needs its own record).
 * Pure.
 */

import type { Alert } from "../alerts.ts";
import { alignLive } from "./aligned.ts";
import { DEMOTION_GAMES, severeDemotion } from "./demotion.ts";
import { DECISIONS, LEDGER_MODELS, type ShadowInput } from "./shadow-types.ts";
import { pairedLoss, recentCalibration } from "./shadow-stats.ts";
import type { ModelEntry, ModelRef } from "./types.ts";
import { unregisteredVersions } from "./versions.ts";

export function productionChecks(
  i: ShadowInput,
  prod: ModelRef | null,
  models: readonly ModelEntry[],
) {
  const alerts: Alert[] = [];
  const demotion = prod
    ? DECISIONS.map((d) => {
        const rows = alignLive(i.forecasts, i.outcomes, prod, null, d.key, i.market[d.key], i.close)
          .filter((x) => x.y !== null)
          .sort((a, b) => a.kickoffMs - b.kickoffMs)
          .slice(-DEMOTION_GAMES);
        const s = severeDemotion({
          n: rows.length,
          vsMarket: pairedLoss(rows, "cand", "market", i.opts),
          slopeCi: recentCalibration(rows, "cand", DEMOTION_GAMES).slopeCi,
        });
        if (s.demote)
          alerts.push({
            id: "production-severe",
            severity: "critical",
            title: `Production model severe at ${d.label}: demote to market consensus`,
            detail: s.reasons.join("; "),
            runbook: "docs/runbook-shadow-mode.md#automatic-demotion",
          });
        return { decision: d.label, n: rows.length, ...s };
      })
    : [];
  for (const m of models.filter(
    (x) =>
      x.slot === i.slot &&
      (x.state === "shadow" || x.state === "production") &&
      !LEDGER_MODELS.has(x.model),
  ))
    for (const v of unregisteredVersions(m.model, models, i.forecasts))
      alerts.push({
        id: "unregistered-version",
        severity: "warn",
        title: `New recorded version of ${m.model}: ${v}`,
        detail:
          "The code or parameters changed. Register the new version to start its own shadow record; the old record is kept apart.",
        runbook: "docs/runbook-shadow-mode.md#new-version",
      });
  return { demotion, alerts };
}

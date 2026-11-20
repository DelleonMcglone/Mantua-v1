/**
 * Task 010 — the weekly shadow evaluation, pure: from the lifecycle log,
 * the live store, the ledger, the run log and the market, every shadow
 * candidate at both decision times against the production model and the
 * market; the pre-registered criteria per candidate (a recommendation at
 * most, never a promotion); the production model's automatic-demotion
 * check over its last 200 games; the monitoring alerts; and recorded
 * versions that are not registered (a code change). Seeded.
 */

import type { Alert } from "../alerts.ts";
import { alignLedger, alignLive, type AlignedRow } from "./aligned.ts";
import { monitorAlerts } from "./alerts.ts";
import { evaluateCriteria, type CriteriaResult, type DecisionEvidence } from "./criteria.ts";
import { replay } from "./events.ts";
import { evaluateDecision, type DecisionReport } from "./shadow-eval.ts";
import { productionChecks } from "./shadow-production.ts";
import { pairedLoss } from "./shadow-stats.ts";
import type { ModelRef } from "./types.ts";
import { DECISIONS, LEDGER_MODELS, type ShadowInput } from "./shadow-types.ts";
export { DECISIONS, LEDGER_MODELS, type ShadowInput, type VaultLine } from "./shadow-types.ts";

export interface CandidateReport {
  model: string;
  decisions: DecisionReport[];
  criteria: CriteriaResult;
}

export interface ShadowEvaluation {
  production: ModelRef | null;
  candidates: CandidateReport[];
  demotion: { decision: string; n: number; demote: boolean; reasons: string[] }[];
  alerts: Alert[];
}

export function shadowEvaluation(i: ShadowInput): ShadowEvaluation {
  const r = replay(i.events);
  const prod = r.slots.get(i.slot)?.production ?? null;
  const shadow = r.models.filter((m) => m.slot === i.slot && m.state === "shadow");
  const alerts: Alert[] = [];
  const rowsFor = (c: ModelRef, d: (typeof DECISIONS)[number]): AlignedRow[] =>
    LEDGER_MODELS.has(c.model)
      ? alignLedger(i.ledger, c.version, d.checkpoint)
      : alignLive(i.forecasts, i.outcomes, c, prod, d.key, i.market[d.key], i.close);
  const vaultOf = (model: string, label: string): DecisionEvidence["vault"] => {
    const l = i.vault.find((v) => v.model === model && v.mode === label);
    return l ? { vsMarketMean: l.paired.logLoss.mean, slopeCi: l.scorecard.slope.ci } : null;
  };
  const drafts = [...new Set(shadow.map((m) => m.model))].flatMap((model) =>
    DECISIONS.flatMap((d) => {
      const version =
        shadow.find((m) => m.model === model && rowsFor(m, d).some((x) => x.cand !== null)) ??
        shadow.find((m) => m.model === model);
      if (!version) return [];
      const rows = rowsFor(version, d);
      const rep = evaluateDecision({
        decision: d.label,
        candidate: version,
        production: prod,
        rows,
        log: i.log,
        runDecision: d.key,
        vault: vaultOf(model, d.label),
        openCritical: 0,
        nowMs: i.nowMs,
        opts: i.opts,
      });
      const vp = pairedLoss(rows, "cand", "prod", i.opts);
      const a = monitorAlerts({
        model,
        decision: d.label,
        failedRuns: rep.ops.failed,
        consecutiveFailures: rep.ops.consecutiveFailures,
        weeklyCoverage: rep.ops.weeklyCoverage,
        slowRuns: rep.ops.slowRuns,
        inputErrors: rep.ops.inputErrors,
        recent: rep.recent,
        vsProduction: vp,
      });
      alerts.push(...a);
      return [{ model, rep, critical: a.filter((x) => x.severity === "critical").length }];
    }),
  );
  const candidates = [...new Set(drafts.map((x) => x.model))].map((model) => {
    const decisions = drafts
      .filter((x) => x.model === model)
      .map((x) => ({ ...x.rep, evidence: { ...x.rep.evidence, openCritical: x.critical } }));
    return { model, decisions, criteria: evaluateCriteria(decisions.map((d) => d.evidence)) };
  });
  const checks = productionChecks(i, prod, r.models);
  alerts.push(...checks.alerts);
  const demotion = checks.demotion;
  return {
    production: prod,
    candidates,
    demotion,
    alerts: [...new Map(alerts.map((a) => [`${a.id}|${a.title}`, a])).values()],
  };
}

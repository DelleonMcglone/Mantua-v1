import { refuseTrialInputs } from "../data-sources/rights-registry.ts";
import { REGISTRY } from "../models/registry.ts";
import type { ProspectiveWindow } from "./prospective-window.ts";
import { preflight, proposal } from "../experiments/prospective-plan.ts";
import { horizonReport, type Observation, type Scheduled } from "./horizon-report.ts";

type Estimate = NonNullable<Observation["candidate"]>;
export type PanelRow = Omit<Observation, "candidate"> & { forecasts: Estimate[] };

// One decision record owns the market snapshot. Never join on nearest future price.
// Synthetic fixtures only until a separate family has been approved and registered.
export function specialistPanel(
  schedule: Scheduled[],
  rows: PanelRow[],
  versions: string[],
  window: ProspectiveWindow,
) {
  if (
    !versions.length ||
    new Set(versions).size !== versions.length ||
    versions.some((v) => !v.trim())
  )
    throw new Error("Invalid frozen versions");
  refuseTrialInputs(...versions);
  const aligned = rows.map(({ forecasts, ...shared }) => {
    const byVersion = new Map(forecasts.map((f) => [f.source, f]));
    if (byVersion.size !== forecasts.length || forecasts.some((f) => !versions.includes(f.source)))
      throw new Error("Duplicate or unknown version");
    const at = shared.consensus?.observedAt;
    const complete = versions.every((version) => {
      const f = byVersion.get(version);
      return (
        f &&
        f.observedAt === at &&
        Number.isSafeInteger(f.receivedAt) &&
        f.receivedAt >= f.observedAt &&
        Number.isFinite(f.p) &&
        f.p >= 0 &&
        f.p <= 1
      );
    });
    return { shared, byVersion, complete, latest: Math.max(...forecasts.map((f) => f.receivedAt)) };
  });
  const kickoffs = new Map(schedule.map((g) => [JSON.stringify([g.league, g.eventId]), g.kickoff]));
  return versions.map((version) => {
    const observations = aligned.map(({ shared, byVersion, complete, latest }) => {
      const kickoff = kickoffs.get(JSON.stringify([shared.league, shared.eventId]));
      const timely = kickoff !== undefined && latest <= kickoff - shared.horizon * 3600000;
      return { ...shared, candidate: complete && timely ? (byVersion.get(version) ?? null) : null };
    });
    return { version, cells: horizonReport(schedule, observations, window) };
  });
}

export function specialistPreflight(
  cohort: string,
  holdouts: readonly { id: string; status: "sealed" | "spent" }[],
) {
  const plan = preflight();
  const specialists = REGISTRY.filter((m) => m.kind === "specialist").map((m) => ({
    version: m.name + "@" + m.version,
    inputs: m.inputs,
  }));
  const hypotheses = specialists.flatMap((m) =>
    proposal.hoursBefore.flatMap((hours) =>
      ["standalone", "blend"].map((variant) => ({ version: m.version, hours, variant })),
    ),
  );
  const family = {
    status: "draft",
    hypotheses,
    adjustment: "Holm",
    alpha: proposal.family.alpha,
    missingP: 1,
  };
  const blockers = [
    ...plan.blockers,
    "Specialist family registration and input rights mapping pending",
  ];
  for (const h of holdouts) if (h.id === cohort) blockers.push(h.status + " holdout excluded");
  return {
    cohort,
    specialists,
    family,
    researchAuthorization: plan.researchAuthorization,
    liveTradingAllowed: plan.liveTradingAllowed,
    promotionAllowed: plan.promotionAllowed,
    blockers,
    allowed: false,
  };
}

/**
 * Task 028 — the preview's risks and portfolio impact sections (8 and 9
 * in screen order). Every number is picked from the source snapshot;
 * nothing is computed here. Pure.
 */

import { pick } from "./pick.ts";
import type { SourceSnapshot } from "./sources.ts";
import type { Section } from "./types.ts";

const sec = (id: Section["id"], title: string, x: Partial<Section>): Section => ({
  id,
  title,
  numbers: [],
  notes: [],
  warnings: [],
  ...x,
});

/** @param s the source snapshot */
export function risksSection(s: SourceSnapshot): Section {
  const r = s.risks;
  return sec("risks", "Risks", {
    notes: [
      `Robustness: ${r.robustness} (Task 019). ${r.why}`,
      ...r.flips.map((f) => `Flips it: ${f}`),
      ...s.call.invalidatedIf.map((x) => `Invalidated if: ${x} (Task 020)`),
      ...r.pending.map((p) => `Pending before kickoff: ${p} (Task 015)`),
      ...(r.waitNote ? [r.waitNote] : []),
    ],
  });
}

/** @param s the source snapshot */
export function portfolioSection(s: SourceSnapshot): Section {
  const x = s.exposure;
  const rs = s.riskStatus;
  const row = (name: "game" | "team", label: string) => [
    pick(
      s,
      `exposure.${name}.usedBefore`,
      `${name}_before`,
      `Exposure to this ${label}, before`,
      "usd",
      "Task 024",
    ),
    pick(
      s,
      `exposure.${name}.usedAfter`,
      `${name}_after`,
      `Exposure to this ${label}, after`,
      "usd",
      "Task 024",
    ),
    pick(
      s,
      `exposure.${name}.limitUsd`,
      `${name}_limit`,
      `Limit for one ${label}`,
      "usd",
      "Tasks 024 and 026",
    ),
  ];
  return sec("portfolio", "Portfolio impact", {
    numbers: [
      pick(
        s,
        "exposure.availableBefore",
        "available_before",
        "Available capital, before",
        "usd",
        "Task 024",
      ),
      pick(
        s,
        "exposure.availableAfter",
        "available_after",
        "Available capital, after the trade",
        "usd",
        "Task 024",
      ),
      ...row("game", "game"),
      ...row("team", "team"),
      pick(
        s,
        "exposure.badWeekBefore",
        "bad_week_before",
        "Bad-week loss with correlation, before",
        "usd",
        "Task 024",
      ),
      pick(
        s,
        "exposure.badWeekAfter",
        "bad_week_after",
        "Bad-week loss with correlation, after",
        "usd",
        "Task 024",
      ),
      pick(
        s,
        "exposure.badWeekChange",
        "bad_week_change",
        "Change in bad-week loss",
        "usd",
        "Task 024",
      ),
      pick(
        s,
        "exposure.concentrationBefore",
        "concentration_before",
        "Effective number of bets, before",
        "count",
        "Task 024",
      ),
      pick(
        s,
        "exposure.concentrationAfter",
        "concentration_after",
        "Effective number of bets, after",
        "count",
        "Task 024",
      ),
      pick(s, "riskStatus.drawdownPct", "drawdown", "Current drawdown", "share", "Task 026"),
    ],
    notes: [
      rs?.factorSignalNote ?? "Risk status not available (Task 026).",
      ...(rs?.responses ?? []).map((r) => `Risk policy response on: ${r}`),
    ],
    warnings: [
      ...(x ? [] : ["The exposure check could not run (Task 024)."]),
      ...(x?.breaches ?? []).map((b) => `Limit breach: ${b} (Task 024)`),
      ...(x?.warnings ?? []).map((w) => `Limit warning: ${w} (Task 024)`),
      ...(rs?.breaches ?? []).map((b) => `Risk policy breach: ${b} (Task 026)`),
      ...(rs?.warnings ?? []).map((w) => `Risk policy warning: ${w} (Task 026)`),
    ],
  });
}

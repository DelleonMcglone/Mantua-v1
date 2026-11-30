import type { ReactNode } from "react";
import { DetailRows } from "./agent-primitives.tsx";
import { Tag } from "./SlateCard.tsx";
import {
  assessmentTone,
  factorStateLabel,
  gapLabel,
  isResearchAssessment,
  venueGapLine,
  type BriefFactor,
  type MatchupBrief,
} from "./slate-card-core.ts";

/**
 * Task 110 — the expanded matchup response (spec §3) as a compact card:
 * the headline numbers and the decision are visible; market snapshot, key
 * factors, why Mantua disagrees, what would invalidate it, and confidence
 * and data quality sit in sections closed by default, so five analyses in
 * one reply stay scannable. `chips` renders the decision's actions.
 */
export function MatchupBriefCard({
  team,
  opponent,
  brief,
  chips,
}: {
  team: string;
  opponent: string;
  brief: MatchupBrief;
  chips: ReactNode;
}) {
  const d = brief.decision;
  const factor = (label: string, f: BriefFactor) => (
    <li key={label} className="flex flex-col gap-0.5">
      <span className="flex items-center gap-1.5">
        <span className="text-text-mute">{label}</span>
        <Tag tone={f.state === "confirmed" ? "up" : f.state === "interpreted" ? "neutral" : "warn"}>
          {factorStateLabel(f.state)}
        </Tag>
      </span>
      <span className="text-text-dim">{f.text}</span>
    </li>
  );
  return (
    <div className="flex flex-col gap-2.5" data-testid="matchup-brief-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] font-semibold">
          {team} vs {opponent}
        </div>
        <span className="flex gap-1">
          <Tag tone={brief.status === "live" ? "up" : "neutral"}>{brief.status}</Tag>
          <Tag tone={brief.snapshot.mantuaPool === "open" ? "up" : "neutral"}>
            pool {brief.snapshot.mantuaPool}
          </Tag>
        </span>
      </div>
      <div className="text-[11px] text-text-mute">
        Kickoff {brief.kickoffEastern} · {brief.dataFreshness}
      </div>

      <DetailRows
        rows={[
          { label: "Sportsbook", value: brief.snapshot.bookProbability },
          { label: "Mantua (same team)", value: brief.snapshot.mantuaProbability },
          { label: "Gap", value: `${gapLabel(brief.snapshot.gapPoints)} pts` },
        ]}
      />

      <p className="text-[12.5px] leading-relaxed text-text">{brief.story}</p>

      <div className="rounded-sm border border-border-soft px-3 py-2.5 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider text-text-mute">Assessment</span>
          <Tag tone={assessmentTone(d.assessment)}>{d.assessment}</Tag>
        </div>
        <div className="mt-1 text-text-dim">{d.reason}</div>
        <div className="mt-1 text-text">
          <span className="text-text-mute">Next step · </span>
          {d.nextStep}
        </div>
        {!d.realTradeAvailable && (
          <div className="mt-1 text-[10.5px] text-text-mute">
            No Mantua market is open for this game: research and paper trading only.
          </div>
        )}
        {isResearchAssessment(d.assessment) && d.researchPlan.length > 0 && (
          <div className="mt-2 text-[12px]" data-testid="brief-research-plan">
            <div className="text-[11px] uppercase tracking-wider text-text-mute">
              Research plan · free first, payable x402 for the rest
            </div>
            <ul className="mt-1 flex flex-col gap-1 text-text-dim">
              {d.researchPlan.map((s) => (
                <li key={s.question}>
                  <span className="font-medium text-text">{s.question}</span>
                  <span className="text-text-mute"> · free: </span>
                  {s.free.map((f) => f.label).join(", ")}
                  {s.paid.length > 0 && (
                    <>
                      <span className="text-text-mute"> · paid: </span>
                      {s.paid.map((p) => p.label).join(", ")}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-2">{chips}</div>
      </div>

      <details className="text-[12px]">
        <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-text-mute">
          Market snapshot
        </summary>
        <div className="mt-1">
          <DetailRows
            rows={[
              { label: "Moneyline", value: brief.snapshot.moneyline },
              { label: "Spread", value: brief.snapshot.spread },
              { label: "Total", value: brief.snapshot.total },
              { label: "Opening → current", value: brief.snapshot.lineMovement },
              {
                label: "Mantua − venues (same team)",
                value: venueGapLine(brief.snapshot) ?? "—",
              },
              { label: "Mantua pool", value: brief.snapshot.mantuaPool },
            ]}
          />
        </div>
      </details>

      <details className="text-[12px]">
        <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-text-mute">
          Key factors
        </summary>
        <ul className="mt-1.5 flex flex-col gap-1.5">
          {factor("Quarterbacks", brief.keyFactors.quarterbacks)}
          {factor("Team strength", brief.keyFactors.teamStrength)}
          {factor("Injuries", brief.keyFactors.injuries)}
          {factor("Venue and schedule", brief.keyFactors.venueSchedule)}
          {brief.keyFactors.weather ? factor("Weather", brief.keyFactors.weather) : null}
          {brief.keyFactors.headToHead ? factor("Head-to-head", brief.keyFactors.headToHead) : null}
          {factor("Market movement", brief.keyFactors.marketMovement)}
          {brief.keyFactors.marketReaction
            ? factor("Line since the injury reports", brief.keyFactors.marketReaction)
            : null}
        </ul>
      </details>

      <details className="text-[12px]">
        <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-text-mute">
          Why Mantua disagrees with the market
        </summary>
        <div className="mt-1.5 flex flex-col gap-1.5">
          <DetailRows
            rows={brief.whyDisagree.drivers.map((x) => ({
              label: x.factor,
              value: `${gapLabel(x.effectPoints)} · ${x.detail}`,
            }))}
          />
          {brief.whyDisagree.hypotheses.length > 0 && (
            <div className="text-text-dim">
              <span className="text-text-mute">Hypotheses (unverified) · </span>
              {brief.whyDisagree.hypotheses.join(" ")}
            </div>
          )}
          <div className="text-[11px] text-text-mute">{brief.whyDisagree.calibrationNote}</div>
        </div>
      </details>

      <details className="text-[12px]">
        <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-text-mute">
          What could invalidate this read
        </summary>
        <ul className="mt-1.5 flex list-disc flex-col gap-0.5 pl-4 text-text-dim">
          {brief.invalidators.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      </details>

      <details className="text-[12px]">
        <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-text-mute">
          Confidence and data quality
        </summary>
        <div className="mt-1">
          <DetailRows
            rows={[
              { label: "Forecast calibration", value: brief.confidence.forecastCalibration },
              {
                label: "Data quality",
                value: `${brief.confidence.dataQuality}${
                  brief.confidence.dataQualityReasons.length
                    ? ` — ${brief.confidence.dataQualityReasons.join("; ")}`
                    : ""
                }`,
              },
              { label: "Market comparison", value: brief.confidence.marketComparison },
              {
                label: "Unresolved",
                value: brief.confidence.unresolved.length
                  ? brief.confidence.unresolved.join("; ")
                  : "none material",
              },
            ]}
          />
        </div>
      </details>
    </div>
  );
}

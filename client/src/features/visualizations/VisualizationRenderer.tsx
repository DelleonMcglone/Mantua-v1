import { CalibrationChart } from "./CalibrationChart.tsx";
import { EvCalculator } from "./EvCalculator.tsx";
import { LiveScoreboard } from "./LiveScoreboard.tsx";
import { MarketDivergence } from "./MarketDivergence.tsx";
import { ModelComparison } from "./ModelComparison.tsx";
import { PortfolioExposureChart } from "./PortfolioExposureChart.tsx";
import { ProbabilityBar } from "./ProbabilityBar.tsx";
import { ProbabilityHistory } from "./ProbabilityHistory.tsx";
import { TeamComparison } from "./TeamComparison.tsx";
import { VenueComparison } from "./VenueComparison.tsx";
import type { Visualization } from "./visualization-types.ts";

/**
 * Task 116 — one visualization, drawn by the component for its kind. The
 * kinds are a closed union the adapters build from validated tool results;
 * nothing here runs markup or values the model wrote.
 */
export function VisualizationRenderer({ viz }: { viz: Visualization }) {
  switch (viz.kind) {
    case "matchup_probability":
      return <ProbabilityBar viz={viz} />;
    case "team_comparison":
      return <TeamComparison viz={viz} />;
    case "divergence":
      return <MarketDivergence viz={viz} />;
    case "venue_comparison":
      return <VenueComparison viz={viz} />;
    case "probability_history":
      return <ProbabilityHistory viz={viz} />;
    case "live_game":
      return <LiveScoreboard viz={viz} />;
    case "ev_simulator":
      return <EvCalculator viz={viz} />;
    case "portfolio_exposure":
      return <PortfolioExposureChart viz={viz} />;
    case "model_comparison":
      return <ModelComparison viz={viz} />;
    case "calibration":
      return <CalibrationChart viz={viz} />;
  }
}

/**
 * The visualizations of one tool step, in both chats. Renders nothing when
 * the step has none, so pills, cards and prose are left exactly as they were.
 */
export function StepVisualizations({ items }: { items: readonly Visualization[] | undefined }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2.5" data-testid="step-visualizations">
      {items.map((v) => (
        <VisualizationRenderer key={v.id} viz={v} />
      ))}
    </div>
  );
}

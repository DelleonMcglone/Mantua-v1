import type { ReactNode } from "react";
import { analysisCard, type AnalysisResult } from "@/features/agent/agent-cards.ts";
import { DetailRows } from "@/features/agent/agent-primitives.tsx";
import { MatchupBriefCard } from "@/features/agent/MatchupBriefCard.tsx";
import { PredictionMarketCard } from "@/features/agent/PredictionMarketCard.tsx";
import { ResearchDossierCard } from "@/features/agent/ResearchDossierCard.tsx";
import { SlateCard } from "@/features/agent/SlateCard.tsx";
import type {
  MatchupBrief,
  PredictionMarketResult,
  ResearchDossier,
  SlateResult,
} from "@/features/agent/slate-card-core.ts";
import type { FollowUp } from "@/features/visualizations/follow-ups.ts";
import {
  analyzePrompts,
  briefPrompts,
  dossierPrompts,
  pricePrompts,
  researchPrompts,
  slatePrompts,
} from "./card-prompts.ts";

type Chips = (prompts: readonly FollowUp[]) => ReactNode;

interface Props {
  data: unknown;
  /** Every question the reader has asked in the thread. */
  asked: readonly string[];
  chips: Chips;
}

function AnalysisCard({ data, asked, chips }: Props) {
  const raw = data as AnalysisResult & { brief?: MatchupBrief | null };
  if (raw.brief) {
    const [away, home] = raw.side === "home" ? [raw.opponent, raw.team] : [raw.team, raw.opponent];
    return (
      <MatchupBriefCard
        team={raw.team}
        opponent={raw.opponent}
        brief={raw.brief}
        chips={chips(briefPrompts(`${away} @ ${home}`, raw.brief, asked))}
      />
    );
  }
  const c = analysisCard(raw);
  return (
    <div className="flex flex-col gap-2">
      <div className="text-[13px] font-semibold">{c.title}</div>
      <div className="text-[13px] text-text-dim">{c.headline}</div>
      <DetailRows rows={c.evidence} />
      {c.risks.length > 0 && (
        <div className="text-[11px] text-text-mute">Risks: {c.risks.join(" · ")}</div>
      )}
    </div>
  );
}

/**
 * The Sports Agent's own cards in the home chat, for a result card-check.ts
 * has passed. Their chips ask here, and none of them trades: the paper
 * trade chips and the analysis card's buying line are left out.
 */
export function AgentCard({ tool, data, asked, chips }: Props & { tool: string }) {
  switch (tool) {
    case "mantua_analyze_market":
      return <AnalysisCard data={data} asked={asked} chips={chips} />;
    case "mantua_slate_intelligence": {
      const slate = data as SlateResult;
      return (
        <SlateCard
          slate={slate}
          chips={chips(slatePrompts(slate))}
          analyzeChip={(matchup) => chips(analyzePrompts(matchup, asked))}
          researchChip={(matchup) => chips(researchPrompts(matchup, asked))}
        />
      );
    }
    case "mantua_prediction_market_prices": {
      const result = data as PredictionMarketResult;
      return <PredictionMarketCard result={result} chips={chips(pricePrompts(result, asked))} />;
    }
    case "mantua_research_further": {
      const dossier = data as ResearchDossier;
      return (
        <ResearchDossierCard dossier={dossier} chips={chips(dossierPrompts(dossier, asked))} />
      );
    }
    default:
      return null;
  }
}
